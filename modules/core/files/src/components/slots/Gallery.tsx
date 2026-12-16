export default function Gallery({ name }: { name: string }) {
  return <div role="img" aria-label={name} className="aspect-square w-full rounded-card border border-line bg-line/40" />;
}
