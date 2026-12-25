/// <reference types="vite/client" />
import type { PlanariaApi } from '../../preload/index'

declare global {
  interface Window {
    planaria: PlanariaApi
  }
}
