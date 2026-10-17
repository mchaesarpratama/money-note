import { redirect } from "next/navigation";
import { isServerSessionAuthenticated } from "@/lib/auth";
import { DashboardClient } from "@/components/DashboardClient";

export default async function HomePage() {
  const authed = await isServerSessionAuthenticated();
  if (!authed) {
    redirect("/login");
  }

  return <DashboardClient />;
}
