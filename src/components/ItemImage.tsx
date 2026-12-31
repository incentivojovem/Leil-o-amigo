import { useEffect, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { loadItemImage } from '../lib/auctionService';
import { resolveAssetUrl } from '../lib/format';

interface ItemImageProps {
  itemId: string;
  imageUrl: string;
  hasUploadedImage: boolean;
  alt: string;
  className?: string;
}

export function ItemImage({
  itemId,
  imageUrl,
  hasUploadedImage,
  alt,
  className = '',
}: ItemImageProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string>(
    hasUploadedImage ? '' : resolveAssetUrl(imageUrl)
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);

    if (!hasUploadedImage) {
      setResolvedSrc(resolveAssetUrl(imageUrl));
      return;
    }

    loadItemImage(itemId)
      .then((dataUrl) => {
        if (!active) return;
        if (dataUrl) {
          setResolvedSrc(dataUrl);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [itemId, imageUrl, hasUploadedImage]);

  if (!resolvedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#E8EDF7] text-[#475569] select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        <ImageIcon className="w-7 h-7 opacity-45 mb-1.5" strokeWidth={1.5} />
        <span className="text-xs opacity-75 px-3 text-center line-clamp-1">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-[#E8EDF7] ${className}`}
    />
  );
}
