import { HTMLAttributes } from "react"; import { cn } from "../../lib/utils"; export const Separator=({className,...p}:HTMLAttributes<HTMLDivElement>)=><div className={cn("",className)} {...p}/>;
