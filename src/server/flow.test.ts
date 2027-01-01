import {it,expect,vi} from "vitest"
import sharp from "sharp"
import type {Bundle,PublicAtlasPin} from "../domain/model"
import {project} from "../domain/policy"
vi.stubEnv("STORAGE_MODE","memory")
vi.stubEnv("GEMINI_MODE","mock")
const {GET}=await import("../app/api/[...path]/route")
const {store,load,config}=await import("./store")
const {demoToken}=await import("./auth")
const {reserve}=await import("./auth/budget")
const {sanitize,read}=await import("./media")
const user=demoToken(),other=demoToken()
async function api(path:string,data?:unknown,token=user,method=data?"POST":"GET",key=""){
 const res=await GET(new Request("http://"+"localhost/api/"+path,{method,headers:{authorization:"Bearer "+token,"X-User-Gemini-Key":key},body:data?JSON.stringify(data):undefined}))
 const value=await res.json()
 if(!res.ok)throw Error(res.status+" "+value.error)
 return value
}
it("INV-3 rejects fake uploads and removes EXIF even on rotated input",async()=>{
 const photo=await sharp({create:{width:2200,height:600,channels:3,background:"red"}}).jpeg().withMetadata({orientation:6}).toBuffer()
 expect((await sharp(photo).metadata()).exif).toBeDefined()
 const {data}=await sanitize(photo)
 const meta=await sharp(data).metadata()
 expect(meta.height).toBe(2048);expect(meta.exif).toBeUndefined()
 await expect(sanitize(Buffer.from("<svg/>"))).rejects.toThrow()
 await expect(sanitize(Buffer.alloc(8388609))).rejects.toThrow()
})
it("INV-6 serializes simultaneous reservations and rolls back aborted writes",async()=>{
 const cfg=await store.atomic(config)
 await store.atomic(async tx=>tx.put("config","runtime",{...cfg,dailyCardBudget:1}))
 const all=await Promise.all(Array.from({length:8},()=>store.atomic(tx=>reserve(tx,"card","test"))))
 expect(all.filter(Boolean)).toHaveLength(1)
 await expect(store.atomic(async tx=>{await reserve(tx,"sheet","rollback");throw Error()})).rejects.toThrow()
 expect(await store.atomic(tx=>tx.get("usage_daily","rollback-sheet"))).toBeNull()
 await store.atomic(async tx=>tx.put("config","runtime",cfg))
})
it("INV-1,2,4,6,7,9 follows an anonymous bundle across owner review and removal",async()=>{
 const text="  Daylight at the corner table.  "
 await api("atlas/snapshot")
 await api("session",{age:true,lang:"en",code:"",source:"direct"})
 const {token}=await api("me/recovery",{})
 expect((await api("recover",{token})).token).toBe(user)
 const first={slot:"ideal",text,when:"",where:"Kyoto, Japan"}
 const answer={slot:"memory0",text:"A quiet afternoon",when:"summer 2018",where:""}
 await api("interview/turn",{slot:"memory0",text:answer.text,lang:"en"})
 await expect(api("interview/turn",{slot:"memory0",text:"Again",lang:"en"})).rejects.toThrow("429")
 let b:Bundle=await api("draft",{items:[first,{...answer,text:""}],lang:"en"})
 const id=b.contribution.id
 const paint={id,revision:b.contribution.revision,kind:"card",idempotencyKey:"one"}
 b=await api("paint",paint)
 expect((await api("paint",paint)).card.versions).toHaveLength(1)
 await expect(api("paint",{...paint,revision:b.contribution.revision,idempotencyKey:"two"})).rejects.toThrow("402")
 const secret="temporary"
 b=await api("paint",{...paint,revision:b.contribution.revision,idempotencyKey:"three"},user,"POST",secret)
 expect(b.card?.versions).toHaveLength(2)
 b=await api("paint",{...paint,revision:b.contribution.revision,idempotencyKey:"sheet",kind:"sheet"})
 const sharing={id,revision:b.contribution.revision,public:true,rights:true,name:"",sprites:[b.entries[0].id],photos:[],cardOK:false,includeCard:false}
 await expect(api("submit",sharing,other)).rejects.toThrow()
 await expect(api("submit",{...sharing,includeCard:true})).rejects.toThrow()
 b=await api("submit",sharing)
 const review="admin/review/"+id
 expect((await api("admin/queue")).queue[0].entries).toHaveLength(1)
 await api(review,{action:"screen",revision:b.contribution.revision,holdPhoto:false})
 const before=await api("atlas/snapshot")
 expect(before).toHaveLength(3)
 const fresh=await store.atomic(tx=>load(tx,id))
 await api(review,{action:"approved",revision:fresh.contribution.revision,holdPhoto:true})
 const snap:PublicAtlasPin[]=await api("atlas/snapshot")
 expect(snap).toHaveLength(4)
 const pin=snap.find(p=>p.originalText===text)!
 expect(pin.cardImageUrl).toBeNull();expect(pin.photoUrl).toBeNull()
 for(const field of ["ownerUid","interviewTranscript","personal","private/","quiet afternoon",user.split(".")[0]])expect(JSON.stringify(snap)).not.toContain(field)
 const live=await store.atomic(tx=>load(tx,id)),e=live.entries[0]
 expect(e.rawText).toBe(text);expect(e.interviewTranscript.at(-1)?.text).toBe(text)
 e.sharePhotoPublicly=true;e.media.push({id:"a",exifStripped:true,height:1,width:1,mimeType:"image/webp",r2Key:"private/x",uploadedAt:1})
 expect(project(live,e,"g",k=>k)?.photoUrl).toBeNull()
 live.contribution.review.photoHeldBackByAdmin=false
 expect(project(live,e,"g",k=>k)?.photoUrl).toBe("photo")
 e.sprite.endorsedForPublic=false
 expect(project(live,e,"g",k=>k)).toBeNull()
 const exp=JSON.stringify(await api("me/export"))
 expect(exp).not.toContain(secret);expect(exp).not.toContain("recoveryTokenHash")
 await api("unpublish",{id,revision:live.contribution.revision})
 expect(await api("atlas/snapshot")).toEqual(before)
 await expect(read(pin.spriteUrl.slice(12))).rejects.toThrow()
 await api("me/account",undefined,user,"DELETE")
 await expect(api("me")).rejects.toThrow("404")
 await expect(api("recover",{token})).rejects.toThrow("401")
 await expect(read(e.sprite.r2Key!)).rejects.toThrow()
})
it("INV-8 live mode cannot silently fall back to a mock",async()=>{
 const {isMock,paint}=await import("./gemini")
 vi.stubEnv("GEMINI_MODE","live");vi.stubEnv("GEMINI_API_KEY","")
 expect(isMock()).toBe(false)
 await expect(paint(["garden"],true)).rejects.toThrow("configured")
 vi.stubEnv("GEMINI_MODE","mock")
})
