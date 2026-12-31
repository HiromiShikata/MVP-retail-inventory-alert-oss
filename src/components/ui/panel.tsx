import { type ReactNode } from "react";
import { Card } from "./card";
export const Panel=({children,className=""}:{children:ReactNode;className?:string})=><Card className={`border-border bg-card p-4 min-w-0 ${className}`}>{children}</Card>;
