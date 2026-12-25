"use client";

export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <main className="center">
      <section className="card empty">
        <b>The dashboard could not load</b>
        <span>Your data is safe. The database may still be waking up.</span>
        <button className="btn solid" type="button" onClick={() => retry()}>Try again</button>
      </section>
    </main>
  );
}
