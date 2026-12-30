/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** Set by src/middleware.ts from the URL prefix. */
    lang: 'en' | 'sv';
  }
}

/** Set by astro.config.mjs (vite.define): this build's name, for the page cache key. */
declare const __BUILD_ID__: string;
