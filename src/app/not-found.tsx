import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page">
      <h1>This page does not exist</h1>
      <p><Link href="/">Go to Genie</Link> or <Link href="/restaurants">see the restaurants</Link>.</p>
    </main>
  );
}
