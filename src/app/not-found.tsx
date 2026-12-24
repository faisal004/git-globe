import { UsernameForm } from "@/components/username-form";

export default function NotFound() {
  return (
    <main className="plain">
      <h1>No globe here</h1>
      <UsernameForm label="Try a username" />
    </main>
  );
}
