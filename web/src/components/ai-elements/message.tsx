// Basado en AI Elements (Message, MessageContent, MessageResponse). MessageResponse se simplifica:
// el modelo local responde en texto plano, así que no se carga un motor de Markdown (solo **negritas** y saltos).
import type { UIMessage } from 'ai';
import type { HTMLAttributes, ReactNode } from 'react';
import { Fragment, memo } from 'react';
import { cn } from '@/lib/utils';

export type MessageProps = HTMLAttributes<HTMLDivElement> & { from: UIMessage['role'] };

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div
    className={cn('group flex w-full flex-col gap-2', from === 'user' ? 'is-user ml-auto max-w-[85%] items-end' : 'is-assistant max-w-full', className)}
    {...props}
  />
);

export const MessageContent = ({ children, className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      'flex w-fit min-w-0 max-w-full flex-col gap-3 text-sm',
      'group-[.is-user]:rounded-2xl group-[.is-user]:rounded-br-md group-[.is-user]:bg-primary group-[.is-user]:px-4 group-[.is-user]:py-2.5 group-[.is-user]:text-primary-foreground',
      'group-[.is-assistant]:w-full group-[.is-assistant]:text-foreground',
      className,
    )}
    {...props}
  >
    {children}
  </div>
);

function negritas(linea: string): ReactNode[] {
  return linea.split(/(\*\*[^*]+\*\*)/g).map((t, i) =>
    t.startsWith('**') && t.endsWith('**') ? <strong key={i} className="font-semibold">{t.slice(2, -2)}</strong> : <Fragment key={i}>{t}</Fragment>);
}

export const MessageResponse = memo(({ children, className }: { children: string; className?: string }) => (
  <div className={cn('text-[0.9375rem] leading-relaxed whitespace-pre-wrap', className)}>
    {children.split('\n').map((l, i, a) => <Fragment key={i}>{negritas(l)}{i < a.length - 1 && '\n'}</Fragment>)}
  </div>
));
MessageResponse.displayName = 'MessageResponse';
