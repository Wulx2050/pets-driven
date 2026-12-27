import { PET_CELL_SIZE } from "@pets-driven/pet-engine/pets/assets/pet-atlas";
import type { PetSpriteFrame } from "@pets-driven/pet-engine/pets/rendering/pet-sprite-frame";
import { type CSSProperties, useEffect, useState } from "react";

type PetSpriteHtmlProps = {
  imageUrl: string;
  frame: PetSpriteFrame;
  alt: string;
  className?: string;
  style?: CSSProperties;
};

export function PetSpriteHtml({ imageUrl, frame, alt, className, style }: PetSpriteHtmlProps) {
  const [rows, setRows] = useState(9);
  useEffect(() => {
    const sprite = new Image();
    sprite.onload = () => {
      const { naturalHeight: height, naturalWidth: width } = sprite;
      setRows(height * 8 * PET_CELL_SIZE.width === width * 11 * PET_CELL_SIZE.height ? 11 : 9);
    };
    sprite.src = imageUrl;
    return () => {
      sprite.onload = null;
    };
  }, [imageUrl]);
  const scaleY = frame.drawSize.height / frame.source.height;
  const scaleX = frame.drawSize.width / frame.source.width;
  const backgroundWidth = PET_CELL_SIZE.width * 8 * scaleX;
  const backgroundHeight = PET_CELL_SIZE.height * rows * scaleY;

  return (
    <span
      aria-label={alt}
      role="img"
      className={className}
      style={{
        ...style,
        backgroundImage: `url(${imageUrl})`,
        backgroundPosition: `${-frame.source.x * scaleX}px ${-frame.source.y * scaleY}px`,
        backgroundRepeat: "no-repeat",
        backgroundSize: `${backgroundWidth}px ${backgroundHeight}px`,
        display: "inline-block",
        height: `${frame.drawSize.height}px`,
        overflow: "hidden",
        width: `${frame.drawSize.width}px`,
      }}
    />
  );
}
