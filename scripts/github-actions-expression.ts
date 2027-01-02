export type Scalar = string | boolean | null;
export type Token = {
  kind: "string" | "identifier" | "operator";
  text: string;
  value?: string;
};

const tokenPattern =
  /\s*(?:('(?:[^']|'')*')|(==|!=|&&|\|\||!|\(|\))|([A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)*))/y;

const tokenize = (source: string): Token[] => {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    tokenPattern.lastIndex = index;
    const match = tokenPattern.exec(source);
    if (match === null) {
      if (source.slice(index).trim() === "") {
        break;
      }
      throw new Error(
        `Unsupported expression token at ${index}: ${source.slice(index)}`,
      );
    }
    index = tokenPattern.lastIndex;
    if (match[1] !== undefined) {
      tokens.push({
        kind: "string",
        text: match[1],
        value: match[1].slice(1, -1).replace(/''/g, "'"),
      });
    } else if (match[2] !== undefined) {
      tokens.push({ kind: "operator", text: match[2] });
    } else {
      tokens.push({ kind: "identifier", text: match[3] });
    }
  }
  return tokens;
};

const truthy = (value: Scalar): boolean => {
  if (value === null || value === false || value === "") {
    return false;
  }
  return true;
};

const normalize = (value: Scalar): string => {
  if (value === null) {
    return "";
  }
  return String(value);
};

const looseEqual = (left: Scalar, right: Scalar): boolean =>
  normalize(left).toLowerCase() === normalize(right).toLowerCase();

export const evaluateExpression = (
  source: string,
  lookup: (path: string) => Scalar,
  call: (name: string) => boolean,
): boolean => {
  const tokens = tokenize(source);
  let position = 0;
  const peek = (): Token | undefined => tokens[position];
  const isOperator = (text: string): boolean =>
    peek()?.kind === "operator" && peek()?.text === text;
  const take = (): Token => {
    const token = tokens[position];
    if (token === undefined) {
      throw new Error(`Unexpected end of expression: ${source}`);
    }
    position += 1;
    return token;
  };

  const parsePrimary = (): Scalar => {
    const token = take();
    if (token.kind === "string") {
      return token.value ?? "";
    }
    if (token.kind === "operator" && token.text === "(") {
      const value = parseOr();
      if (!isOperator(")")) {
        throw new Error(`Missing ')' in expression: ${source}`);
      }
      take();
      return value;
    }
    if (token.kind === "identifier") {
      if (isOperator("(")) {
        take();
        if (!isOperator(")")) {
          throw new Error(
            `Unsupported function arguments in expression: ${source}`,
          );
        }
        take();
        return call(token.text);
      }
      return lookup(token.text);
    }
    throw new Error(
      `Unexpected token '${token.text}' in expression: ${source}`,
    );
  };

  const parseUnary = (): Scalar => {
    if (isOperator("!")) {
      take();
      return !truthy(parseUnary());
    }
    return parsePrimary();
  };

  const parseEquality = (): Scalar => {
    let value = parseUnary();
    while (isOperator("==") || isOperator("!=")) {
      const operator = take().text;
      const equal = looseEqual(value, parseUnary());
      value = operator === "==" ? equal : !equal;
    }
    return value;
  };

  const parseAnd = (): Scalar => {
    let value = parseEquality();
    while (isOperator("&&")) {
      take();
      const right = parseEquality();
      value = truthy(value) && truthy(right);
    }
    return value;
  };

  const parseOr = (): Scalar => {
    let value = parseAnd();
    while (isOperator("||")) {
      take();
      const right = parseAnd();
      value = truthy(value) || truthy(right);
    }
    return value;
  };

  const result = parseOr();
  if (position !== tokens.length) {
    throw new Error(`Unexpected trailing tokens in expression: ${source}`);
  }
  return truthy(result);
};
