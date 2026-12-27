import { Box, Typography } from '@mui/material';
import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
}

/** 列表/页面空状态占位 */
export default function EmptyState({ title, description, icon, action }: EmptyStateProps): JSX.Element {
  return (
    <Box className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-muted">
      {icon ? <Box sx={{ fontSize: 48, opacity: 0.6 }}>{icon}</Box> : null}
      <Typography variant="subtitle1" sx={{ color: 'text.primary' }}>{title}</Typography>
      {description ? <Typography variant="body2">{description}</Typography> : null}
      {action}
    </Box>
  );
}
