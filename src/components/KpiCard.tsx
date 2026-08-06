import { LucideIcon } from "lucide-react";

type KpiCardProps = {
  title: string;
  value: number | string;
  icon: LucideIcon;
};

export default function KpiCard({
  title,
  value,
  icon: Icon,
}: KpiCardProps) {
  return (
    <div className="group rounded-2xl border border-gray-200 bg-white p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:border-indigo-300 hover:shadow-xl">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gray-500">
            {title}
          </p>

          <h2 className="mt-4 text-4xl font-bold tracking-tight text-gray-900">
            {value}
          </h2>
        </div>

        <div className="rounded-2xl bg-indigo-100 p-3 transition-all duration-300 group-hover:bg-indigo-600">
          <Icon
            size={24}
            className="text-indigo-600 group-hover:text-white"
          />
        </div>
      </div>
    </div>
  );
}