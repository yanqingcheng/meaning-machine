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
      history.replaceState(null, "", "/me");
      void run(() => restore(token));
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
