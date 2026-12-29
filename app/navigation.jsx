"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChartColumn, BriefcaseBusiness, UserRound, FolderOpen } from "lucide-react";

export function Navigation() {
  const path = usePathname();
  return (
    <header>
      <div className="nav">
        <Link className="brand" href="/"><img src="/favicon.svg" alt="" />Rolefold</Link>
        <nav aria-label="Workspace">
          <Link href="/" aria-current={path === "/" ? "page" : undefined}>
            <BriefcaseBusiness />Jobs
          </Link>
          <Link href="/applications" aria-current={path === "/applications" ? "page" : undefined}>
            <FolderOpen />Applications
          </Link>
          <Link href="/dashboard" aria-current={path === "/dashboard" ? "page" : undefined}>
            <ChartColumn />Dashboard
          </Link>
          <Link href="/profile" aria-current={path === "/profile" ? "page" : undefined}>
            <UserRound />Profile
          </Link>
        </nav>
      </div>
    </header>
  );
}
