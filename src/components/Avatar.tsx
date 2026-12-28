import { useState } from 'react';

interface AvatarProps {
  src?: string;
  label: string;
  alt: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'h-8 w-8 text-xs rounded-lg',
  md: 'h-10 w-10 text-xs rounded-lg',
  lg: 'h-12 w-12 text-sm rounded-xl',
  xl: 'h-16 w-16 text-base rounded-xl',
};

export function Avatar({ src, label, alt, size = 'md', className = '' }: AvatarProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        aria-label={alt}
        className={`flex shrink-0 items-center justify-center bg-[#27272A] font-semibold tracking-tight text-[#FAFAFA] border border-[#3F3F46] select-none ${SIZE_CLASSES[size]} ${className}`}
      >
        {label.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`shrink-0 object-cover bg-[#18181C] border border-[#27272A] ${SIZE_CLASSES[size]} ${className}`}
    />
  );
}
