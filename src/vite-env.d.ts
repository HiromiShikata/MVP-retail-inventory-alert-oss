declare module "cloudflare:test" {
  interface ProvidedEnv {
    DB: D1Database;
  }
}

declare module "*.css";

declare module "*.sql?raw" {
  const content: string;
  export default content;
}

declare module "*.csv?raw" {
  const content: string;
  export default content;
}
