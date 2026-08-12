import Image from "next/image";

type BrandLogoProps = {
  className?: string;
  width?: number;
  height?: number;
  priority?: boolean;
};

export default function BrandLogo({
  className = "",
  width = 120,
  height = 72,
  priority = false,
}: BrandLogoProps) {
  return (
    <Image
      src="/sirik-logo.png"
      alt="SIRIK"
      width={width}
      height={height}
      className={`object-contain ${className}`}
      priority={priority}
    />
  );
}
