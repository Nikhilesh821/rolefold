"use client";
import { Dashboard } from "../dashboard";
import { useWorkspace } from "../use-workspace";

export default function DashboardPage() {
  const workspace = useWorkspace();
  return <main>
    <h1>Dashboard</h1>
    {workspace.error && <p role="alert">{workspace.error}</p>}
    {workspace.ready && <Dashboard {...workspace} />}
  </main>;
}
