import { useEffect, useState } from 'react';
import { Divider, Typography } from '@mui/material';
import CloudOutlinedIcon from '@mui/icons-material/CloudOutlined';
import LocationOnOutlinedIcon from '@mui/icons-material/LocationOnOutlined';
import WbSunnyOutlinedIcon from '@mui/icons-material/WbSunnyOutlined';
import {
  formatChineseDate,
  formatClock,
  formatWeekday,
} from '@shared/utils/weather';
import { useWeather } from '../../hooks/useWeather';

/**
 * 右侧信息栏底部的时间与天气卡片。
 * 时间每秒刷新；天气由共享 useWeather 获取（与背景特效共用一次请求/缓存），
 * 失败只显示占位文本，绝不弹窗或阻塞界面。
 */
export default function DateTimeWeather(): JSX.Element {
  const [now, setNow] = useState<Date>(() => new Date());
  const { weather, city } = useWeather();

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const WeatherIcon = weather && weather.code <= 2 ? WbSunnyOutlinedIcon : CloudOutlinedIcon;

  return (
    <div className="shrink-0 rounded-xl border border-divider/20 bg-base/60 px-4 py-3">
      <Typography
        component="div"
        variant="h4"
        sx={{ fontVariantNumeric: 'tabular-nums', letterSpacing: 2, lineHeight: 1.2 }}
      >
        {formatClock(now)}
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
        {formatChineseDate(now)} · {formatWeekday(now)}
      </Typography>
      <Divider sx={{ my: 1.5 }} />
      {weather ? (
        <div className="flex items-center gap-2">
          <WeatherIcon sx={{ fontSize: 22, color: 'primary.main' }} />
          <Typography variant="body1" sx={{ fontVariantNumeric: 'tabular-nums' }}>
            {weather.temperature}{weather.unit}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {weather.description}
          </Typography>
          <span className="ml-auto flex items-center gap-1 text-xs text-muted">
            <LocationOnOutlinedIcon sx={{ fontSize: 14 }} />
            {city}
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-muted">
          <CloudOutlinedIcon sx={{ fontSize: 20 }} />
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            天气暂不可用
          </Typography>
          <span className="ml-auto flex items-center gap-1 text-xs">
            <LocationOnOutlinedIcon sx={{ fontSize: 14 }} />
            {city}
          </span>
        </div>
      )}
    </div>
  );
}
