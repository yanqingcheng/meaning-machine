import { Header, Footer } from "../client";
import { TrustLanguageBar } from "../ui/TrustLanguageBar";
export default function Terms() {
  return (
    <div data-room="paper">
      <Header />
      <main className="paper legal">
        <TrustLanguageBar />
        <div lang="en">
          <h1>Terms</h1>
          <p>
            Contributors must be at least 18. Share your own material and obtain permission from anyone
            identifiable in a photo or story before uploading. Keep private details, abuse, spam and other
            people’s work out of the atlas.
          </p>
          <h2>Your work stays yours</h2>
          <p>
            You allow us to process and store your contribution so we can make your collection. For
            material you submit publicly, you give us a revocable, non-exclusive licence to reproduce,
            display and translate it on the atlas. Withdraw it at any time from <a href="/me">your page</a>
            .
          </p>
          <p>
            Review every image before sharing. Generated pictures and translations may get things wrong.
            Public submissions require owner approval and can be held or removed. Use the report link on
            any pin to request removal.
          </p>
          <p>
            The first card and sprite sheet are free within daily limits. Optional repaints use your own
            Gemini key and may incur charges from Google. Save a copy of anything you want to keep.
          </p>
        </div>
      </main>
      <Footer />
    </div>
  );
}
