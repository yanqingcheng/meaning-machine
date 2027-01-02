"use client";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Footer, Header, restore, useLanguage } from "../../../client";
import styles from "../../me.module.css";

export default function Recover() {
  const { token } = useParams<{ token: string }>();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);
  const { lang, w, u, picker } = useLanguage();

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Legacy links put the credential in the path. New ones keep it out of HTTP logs.
    const credential = token === "link" ? location.hash.slice(1) : token;
    history.replaceState(null, "", "/me");
    if (!credential) {
      setFailed(true);
      return;
    }
    void restore(credential).catch(() => {
      setFailed(true);
    });
  }, [token]);

  return (
    <div className={styles.page} data-room="paper">
      <div className={styles.unwalled}>
        <Header lang={lang}>
          <a href="/">{u.atlas.title}</a>
          {picker}
        </Header>
        <main className={styles.recoverMain}>
          <h1 className={styles.heading}>{w.me}</h1>
          {failed ? (
            <>
              <p role="alert" data-inline="true" className={styles.recoverError}>
                {u.me.recoverFailed}
              </p>
              <div className={styles.emptyActions}>
                <a className="cta" href="/contribute">
                  {w.add}
                </a>
                <a className={styles.outlineLink} href="/me">
                  {w.me}
                </a>
              </div>
            </>
          ) : (
            <p role="status" aria-live="polite" className={styles.recoverStatus}>
              {u.me.recovering}
            </p>
          )}
        </main>
        <Footer lang={lang} />
      </div>
    </div>
  );
}
