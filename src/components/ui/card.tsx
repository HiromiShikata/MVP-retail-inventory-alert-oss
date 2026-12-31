import { HTMLAttributes } from "react"; import { cn } from "../../lib/utils";
export const Card=({className,...p}:HTMLAttributes<HTMLDivElement>)=><div className={cn("rounded-lg border border-border bg-card text-card-foreground",className)} {...p}/>; export const CardHeader=Card; export const CardContent=Card;
