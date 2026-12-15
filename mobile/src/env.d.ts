/// <reference types="vite/client" />
declare const __APP_VERSION__: string
declare module 'virtual:module-names' {
  const names: Record<'fr' | 'en', Record<string, string>>
  export default names
}
