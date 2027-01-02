import { Header, Footer } from "../client";
import { TrustLanguageBar } from "../ui/TrustLanguageBar";
export default function Privacy() {
  return (
    <div data-room="paper">
      <Header />
      <main className="paper legal">
        <TrustLanguageBar />
        <div lang="en">
          <h1>Privacy</h1>
          <p>
            You can explore without signing in. When you contribute, Firebase gives you a private account.
            Linking Google is optional. Your public name defaults to anonymous. Keep your return link
            secret. Anyone holding it can read and delete your collection.
          </p>
          <h2>What we keep</h2>
          <p>
            We store your replies, interview history, artwork, selected places, approximate dates, sharing
            choices and invite connections in Firestore and Cloudflare R2. Photos are re-encoded to remove
            location metadata. Their visible contents may still identify people or places. Avoid addresses
            and sensitive details.
          </p>
          <p>
            We count visits to the contribution flow, steps, referral categories, errors and estimated
            costs. We use hashed rate limits and Cloudflare Turnstile to limit abuse.
          </p>
          <h2>What Gemini sees</h2>
          <p>
            Gemini processes your replies and photos to suggest questions and scenes, and paints from the
            descriptions. When you submit to the atlas, a background processor checks your selected
            material and prepares translations for owner review. Private artwork can still reflect any part
            of your story.
          </p>
          <p>
            Under{" "}
            <a href="https://ai.google.dev/gemini-api/terms#paid-services">Google’s paid API terms</a>,
            prompts and responses are excluded from product improvement. Google may keep temporary safety
            logs. If you supply your own key, its billing and data terms apply. Unpaid use may include
            human review and model improvement. We use the key for that request only.
          </p>
          <h2>Your choices</h2>
          <p>
            We keep your collection until you delete it. From <a href="/me">your page</a> you can withdraw
            a submission, download your records or permanently delete your account. Private disaster recovery backups expire after seven days,
            plus the time storage providers take to finish deletion. Others may retain
            copies of previously public content. Use “Report / request removal” on a pin to contact the
            reviewer. Leave out private details in your report.
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
