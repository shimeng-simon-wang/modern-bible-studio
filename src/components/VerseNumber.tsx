interface VerseNumberProps {
  label: string;
  as?: 'span' | 'sup';
  className: string;
  showNumber?: boolean;
  isActiveAudio?: boolean;
  isBookmarked?: boolean;
  hasClarity?: boolean;
  hasNote?: boolean;
  showIndicators?: boolean;
}

/** Shared verse numeral + quiet status indicators (live audio pulse, bookmark star, clarity spark, note mark). */
export function VerseNumber({
  label,
  as = 'span',
  className,
  showNumber = true,
  isActiveAudio = false,
  isBookmarked = false,
  hasClarity = false,
  hasNote = false,
  showIndicators = true,
}: VerseNumberProps) {
  const hasVisibleBadge =
    isActiveAudio || (showIndicators && (isBookmarked || hasNote || hasClarity));
  if (!showNumber && !hasVisibleBadge) {
    return null;
  }
  const Tag = as;
  return (
    <Tag className={`${className}${showNumber ? '' : ' is-number-hidden'}`}>
      {showNumber && label}
      {isActiveAudio && (
        <span className="verse-audio-pulse" title="正在朗读本节">
          <span className="sr-only">正在朗读本节</span>
        </span>
      )}
      {showIndicators && isBookmarked && (
        <span className="verse-mark-star" title="已收藏">
          <span aria-hidden="true">★</span>
          <span className="sr-only">已收藏</span>
        </span>
      )}
      {showIndicators && hasNote && (
        <span className="verse-mark-note" title="含笔记" aria-hidden="true">
          ✎
        </span>
      )}
      {showIndicators && hasClarity && (
        <span className="verse-mark-clarity" title="含现代译文亮点" aria-hidden="true">
          ✦
        </span>
      )}
    </Tag>
  );
}
