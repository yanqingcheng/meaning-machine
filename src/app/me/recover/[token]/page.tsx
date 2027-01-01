"use client";
import { useParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { restore, useTask } from "../../../client";
export default function Recover() {
  const { token } = useParams<{ token: string }>(),
    started = useRef(false),
    { run, notice } = useTask();
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      // Legacy links put the credential in the path. New ones keep it out of HTTP logs.
      const credential = token === "link" ? location.hash.slice(1) : token;
      history.replaceState(null, "", "/me");
      void run(() => restore(credential));
    }
  }, [token]);
  return (
    <main className="paper">
      <h1>Your page</h1>
      {notice}
      <a href="/me">Return</a>
    </main>
  );
}
