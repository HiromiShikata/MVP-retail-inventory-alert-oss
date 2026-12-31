import { HTMLAttributes } from "react"; import { cn } from "../../lib/utils"; export const Table=({className,...p}:HTMLAttributes<HTMLDivElement>)=><div className={cn("",className)} {...p}/>;
