import { NextResponse } from "next/server";
import { elderHome } from "@/lib/elder";
import { privateRoute } from "@/lib/session";

/** For an elder's own page: is this still their link, and what is on it. */
export const GET = privateRoute({ who: "anyone" }, async ({ session }) =>
  session.role === "elder" || session.kind === "sample"
    ? NextResponse.json(elderHome(session))
    : NextResponse.json({ error: "This page is for an elder's link.", code: "caller" }, { status: 403 })
);
