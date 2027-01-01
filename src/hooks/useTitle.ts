"use client";

import { useEffect } from "react";
import { APP_NAME } from "@/lib/brand";

export function useTitle(page?: string) {
  useEffect(() => {
    document.title = page ? `${page} | ${APP_NAME}` : APP_NAME;
  }, [page]);
}
