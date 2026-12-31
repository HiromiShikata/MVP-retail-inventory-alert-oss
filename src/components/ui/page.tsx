import { type ReactNode } from "react";
export const Page=({title,children}: {title:string;children:ReactNode})=><div className="space-y-6"><h2 className="text-2xl font-semibold" style={{whiteSpace:"nowrap"}}>{title}</h2>{children}</div>;
