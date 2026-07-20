"use client";

import { useEffect } from "react";

export default function Home() {
  useEffect(() => { void import("../src/main"); }, []);
  return <div id="app" />;
}
