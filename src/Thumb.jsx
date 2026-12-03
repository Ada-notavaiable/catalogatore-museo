import { useEffect, useState } from 'react';

export default function Thumb({ blob, alt, className, eager }) {
  const [url, setUrl] = useState(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return undefined;
    }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  if (!url) return null;
  return (
    <img
      className={className}
      src={url}
      alt={alt || ''}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
    />
  );
}
