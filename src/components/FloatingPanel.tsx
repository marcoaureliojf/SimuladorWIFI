import React, { useState, useRef, useEffect, ReactNode } from 'react';
import { Minimize2, Maximize2, Move } from 'lucide-react';

interface FloatingPanelProps {
  id: string;
  title: string;
  initialX: number;
  initialY: number;
  width: number;
  height?: number | string;
  minimized: boolean;
  onMinimizeToggle: (id: string) => void;
  onFocus: (id: string) => void;
  zIndex: number;
  children: ReactNode;
  containerRef: React.RefObject<any>;
}

export default function FloatingPanel({
  id,
  title,
  initialX,
  initialY,
  width,
  height,
  minimized,
  onMinimizeToggle,
  onFocus,
  zIndex,
  children,
  containerRef,
}: any) {
  const [position, setPosition] = useState({ x: initialX, y: initialY });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartPos = useRef({ x: 0, y: 0 });
  const panelStartPos = useRef({ x: 0, y: 0 });
  const panelRef = useRef<HTMLDivElement>(null);

  // Sync with initial coordinates if modified externally
  useEffect(() => {
    setPosition({ x: initialX, y: initialY });
  }, [initialX, initialY]);

  // Keep positions within boundaries of viewport container
  const clampPosition = (x: number, y: number) => {
    if (!containerRef.current || !panelRef.current) return { x, y };
    const container = containerRef.current.getBoundingClientRect();
    const panel = panelRef.current.getBoundingClientRect();

    const max_x = container.width - panel.width;
    const max_y = container.height - panel.height;

    return {
      x: Math.max(0, Math.min(max_x, x)),
      y: Math.max(0, Math.min(max_y, y)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    // Only drag with left click and when clicking header elements (not buttons/inputs inside)
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('select')) return;

    onFocus(id);
    setIsDragging(true);
    dragStartPos.current = { x: e.clientX, y: e.clientY };
    panelStartPos.current = { x: position.x, y: position.y };

    e.preventDefault();
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('select')) return;

    onFocus(id);
    setIsDragging(true);
    const touch = e.touches[0];
    dragStartPos.current = { x: touch.clientX, y: touch.clientY };
    panelStartPos.current = { x: position.x, y: position.y };
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;

      const dx = e.clientX - dragStartPos.current.x;
      const dy = e.clientY - dragStartPos.current.y;

      let new_x = panelStartPos.current.x + dx;
      let new_y = panelStartPos.current.y + dy;

      const clamped = clampPosition(new_x, new_y);
      setPosition(clamped);
    };

    const handleMouseUp = () => {
      if (isDragging) setIsDragging(false);
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isDragging) return;
      if (e.touches.length === 0) return;

      const touch = e.touches[0];
      const dx = touch.clientX - dragStartPos.current.x;
      const dy = touch.clientY - dragStartPos.current.y;

      let new_x = panelStartPos.current.x + dx;
      let new_y = panelStartPos.current.y + dy;

      const clamped = clampPosition(new_x, new_y);
      setPosition(clamped);
    };

    const handleTouchEnd = () => {
      if (isDragging) setIsDragging(false);
    };

    if (isDragging) {
      document.addEventListener('mousemove', handleMouseMove);
      document.addEventListener('mouseup', handleMouseUp);
      document.addEventListener('touchmove', handleTouchMove);
      document.addEventListener('touchend', handleTouchEnd);
    }

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
    };
  }, [isDragging]);

  const handleHeaderClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    onFocus(id);
  };

  if (minimized) return null;

  return (
    <div
      ref={panelRef}
      onClick={handleHeaderClick}
      onMouseDown={(e) => {
        e.stopPropagation();
      }}
      onTouchStart={(e) => {
        e.stopPropagation();
      }}
      onWheel={(e) => {
        e.stopPropagation();
      }}
      style={{
        position: 'absolute',
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: `${width}px`,
        zIndex: zIndex,
      }}
      className={`bg-[#0f172a]/90 backdrop-blur-md rounded-lg border border-slate-700 shadow-2xl flex flex-col overflow-hidden text-slate-100 select-text pointer-events-auto hover:shadow-blue-950/30 max-h-[85vh] ${
        isDragging ? '' : 'transition-colors duration-300'
      }`}
    >
      {/* Panel Header */}
      <div
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
        className="px-3 py-1.5 bg-slate-800/80 border-b border-slate-700 flex items-center justify-between cursor-move select-none text-[10px] font-bold uppercase tracking-wider text-slate-300"
      >
        <div className="flex items-center gap-1.5 overflow-hidden">
          <Move size={11} className="text-slate-400 flex-shrink-0" />
          <span className="truncate">{title}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onMinimizeToggle(id);
            }}
            className="p-0.5 rounded text-slate-400 hover:text-slate-100 hover:bg-slate-700 transition"
            title="Minimizar janela"
          >
            <Minimize2 size={11} />
          </button>
        </div>
      </div>

      {/* Panel Content BODY */}
      <div 
        className="p-3 overflow-y-auto custom-scrollbar flex-1 text-xs bg-gradient-to-b from-transparent to-slate-950/30"
        style={{ height: height ? height : 'auto' }}
      >
        {children}
      </div>
    </div>
  );
}
