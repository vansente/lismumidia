import { Alert, Snackbar } from '@mui/material';
import { create } from 'zustand';

export type ToastSeverity = 'success' | 'error' | 'info' | 'warning';

interface ToastItem {
  id: number;
  message: string;
  severity: ToastSeverity;
}

interface ToastState {
  current: ToastItem | null;
  push: (message: string, severity: ToastSeverity) => void;
  close: () => void;
}

let nextToastId = 1;

/** 全局提示状态：任何模块均可调用 showToast，无需 Provider */
export const useToastStore = create<ToastState>((set) => ({
  current: null,
  push: (message, severity) => set({ current: { id: nextToastId++, message, severity } }),
  close: () => set({ current: null }),
}));

export function showToast(message: string, severity: ToastSeverity = 'info'): void {
  useToastStore.getState().push(message, severity);
}

/** 全局 Snackbar 宿主：统一展示 IPC 错误与业务提示 */
export default function ToastHost(): JSX.Element {
  const current = useToastStore((state) => state.current);
  const close = useToastStore((state) => state.close);

  return (
    <Snackbar
      key={current?.id ?? 'empty'}
      open={Boolean(current)}
      autoHideDuration={3600}
      onClose={close}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={{ bottom: '84px !important' }}
    >
      <Alert onClose={close} severity={current?.severity ?? 'info'} variant="filled" sx={{ width: '100%' }}>
        {current?.message ?? ''}
      </Alert>
    </Snackbar>
  );
}
