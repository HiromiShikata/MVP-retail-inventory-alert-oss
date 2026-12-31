declare interface D1PreparedStatement { bind(...values: unknown[]): D1PreparedStatement; all<T = { permissionId: string }>(): Promise<{results:T[]}>; first<T>(): Promise<T|undefined>; run(): Promise<unknown>; }
declare interface D1Database { prepare(sql:string): D1PreparedStatement; batch(statements:D1PreparedStatement[]): Promise<unknown[]>; }
