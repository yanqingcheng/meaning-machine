import type { Metadata } from "next";
import { Header, Footer } from "../client";
import { TrustLanguageBar } from "../ui/TrustLanguageBar";

export const metadata: Metadata = {
  title: "About | Meaning Machine",
  description:
    "The Meaning Machine is a collaborative project that invites you to share with the world what a good life means for you, what you find meaningful, and your hopes for 2027.",
};

export default function About() {
  return (
    <div data-room="paper">
      <Header />
      <main className="paper legal">
        <TrustLanguageBar />
        <div lang="en">
          <h1>The Meaning Machine</h1>
          <p>
            The Meaning Machine is a collaborative project that invites you to share with the world
            what a good life means for you, what you find meaningful, and your hopes for 2027.
          </p>
          <p>
            The Meaning Machine will make you an individual piece of artwork based on what you share.
            Share what you choose to the globe, where approved entries appear as illustrated map pins
            inspired by your contributions. As more contributions are added, the Meaning Machine will
            grow and create new explorable artistic representations of the full complexity and
            diversity of what is meaningful to the people around the world who have taken part in the
            project.
          </p>
          <p>
            The Meaning Machine is a project by{" "}
            <a href="https://yanqingcheng.com">Yanqing Cheng (Qing)</a>, created as part of the{" "}
            <a href="https://cerebralvalley.ai/e/gemini-new-year-hackathon">
              Gemini New Year’s Hackathon 2027
            </a>
            . The theme of the hackathon is <em>“What does the future you want look like?”</em> Meaning
            Machine turns this question to all of you, to visualise what it could all mean together.
          </p>
          <div className="row" style={{ marginTop: "var(--s7)" }}>
            <a className="cta" href="/">
              Explore the world
            </a>
            <a className="cta outline" href="/contribute">
              Contribute your own
            </a>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
