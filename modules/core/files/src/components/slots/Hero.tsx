import Link from "next/link";

export default function Hero({ storeName }: { storeName: string }) {
  return (
    <section className="rounded-card border border-line bg-surface px-8 py-16">
      <p className="text-sm uppercase tracking-widest text-muted">Welcome</p>
      <h1 className="mt-3 font-display text-4xl text-ink md:text-5xl">{storeName}</h1>
      <Link href="/products" className="mt-8 inline-block rounded-card bg-brand px-5 py-3 text-white">Shop all products</Link>
    </section>
  );
}
