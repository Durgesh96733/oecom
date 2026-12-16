"use client";

/** Generic error page: never shows error details to visitors (generic-prod-errors). */
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="py-20 text-center">
      <h1 className="font-display text-3xl">Something went wrong</h1>
      <button type="button" onClick={reset} className="mt-6 underline">Try again</button>
    </div>
  );
}
