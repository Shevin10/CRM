import Link from "next/link";
import { ChevronRight, LucideIcon } from "lucide-react";

type KpiCardProps = {
  title: string;
  value: number | string;
  icon: LucideIcon;
  href?: string;
};

export default function KpiCard({
  title,
  value,
  icon: Icon,
  href,
}: KpiCardProps) {
  const content = (
    <>
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-gray-500 sm:text-sm">
            {title}
          </p>

          <h2 className="mt-2 break-words text-2xl font-bold tracking-tight text-gray-900 sm:mt-3 sm:text-3xl lg:text-4xl">
            {value}
          </h2>
        </div>

        <div className="shrink-0 rounded-2xl bg-indigo-100 p-2.5 transition-all duration-300 group-hover:bg-indigo-600 sm:p-3">
          <Icon
            size={22}
            className="text-indigo-600 transition-colors group-hover:text-white"
          />
        </div>
      </div>

      {href && (
        <div className="mt-3 flex items-center gap-1 text-xs font-medium text-indigo-600 opacity-0 transition-opacity duration-200 group-hover:opacity-100 sm:text-sm">
          View module
          <ChevronRight size={14} aria-hidden="true" />
        </div>
      )}
    </>
  );

  const className =
    "group min-w-0 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-indigo-300 hover:shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 sm:p-5 lg:p-6";

  if (href) {
    return (
      <Link href={href} className={`${className} cursor-pointer`}>
        {content}
      </Link>
    );
  }

  return <div className={className}>{content}</div>;
}
