import { Welcome } from "@/components/auth/Welcome";

// Page: only places component packages and shared UI. No logic, no API calls.
// Redirecting a signed-in person (PBI-043 AC2) comes with sessions (PBI-042).
export default function Home() {
  return <Welcome />;
}
