import { useState } from 'react';
import { Box, Dialog, DialogTitle, IconButton, Tab, Tabs } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useSettingsStore } from '../../store/settingsStore';
import GeneralSettings from './GeneralSettings';
import AppearanceSettings from './AppearanceSettings';
import LyricSettings from './LyricSettings';
import SourceSettings from './SourceSettings';
import DataTransferSettings from './DataTransferSettings';

const TABS = ['常规', '外观', '歌词', '音源管理', '数据'];

/** 安卓端裁剪版设置对话框：窄屏 12~16px 内边距，Tabs 可横向滚动不溢出 */
export default function SettingsDialog(): JSX.Element {
  const open = useSettingsStore((state) => state.dialogOpen);
  const close = useSettingsStore((state) => state.closeDialog);
  const [tab, setTab] = useState(0);

  return (
    <Dialog
      open={open}
      onClose={close}
      maxWidth="sm"
      fullWidth
      PaperProps={{ sx: { m: { xs: 1, sm: 2 }, width: { xs: 'calc(100% - 16px)', sm: '100%' }, maxWidth: { xs: '100%', sm: '600px' } } }}
    >
      <DialogTitle className="flex items-center justify-between" sx={{ px: { xs: 1.5, sm: 3 }, py: { xs: 1, sm: 2 } }}>
        设置
        <IconButton size="small" onClick={close} aria-label="关闭设置">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <Box sx={{ borderBottom: 1, borderColor: 'divider', minWidth: 0, maxWidth: '100%' }}>
        <Tabs
          value={tab}
          onChange={(_event, value: number) => setTab(value)}
          variant="scrollable"
          scrollButtons="auto"
          sx={{ minWidth: 0, maxWidth: '100%' }}
        >
          {TABS.map((label) => <Tab key={label} label={label} />)}
        </Tabs>
      </Box>
      <Box sx={{ p: { xs: 1.5, sm: 3 }, minHeight: { xs: 280, sm: 360 }, minWidth: 0, maxWidth: '100%' }}>
        {tab === 0 ? <GeneralSettings /> : null}
        {tab === 1 ? <AppearanceSettings /> : null}
        {tab === 2 ? <LyricSettings /> : null}
        {tab === 3 ? <SourceSettings /> : null}
        {tab === 4 ? <DataTransferSettings /> : null}
      </Box>
    </Dialog>
  );
}
