export class ForbiddenError extends Error { constructor() { super("権限がありません"); } }
export class NotFoundError extends Error { constructor() { super("Not found"); } }
export class ConflictError extends Error { constructor(message: string) { super(message); } }
export class InvalidInputError extends Error {}
