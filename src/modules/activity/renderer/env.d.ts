/// <reference types="vite/client" />
import type { DamApi } from "@activity-shared/ipc";

declare global {
  interface Window {
    dam: DamApi;
  }
}

export {};
