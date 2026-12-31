/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** Set by src/middleware.ts from the URL prefix. */
    lang: 'en' | 'sv';
  }
}

/** The Worker's bindings (wrangler.jsonc). Only what lib/kv.ts reads is typed there. */
declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}
