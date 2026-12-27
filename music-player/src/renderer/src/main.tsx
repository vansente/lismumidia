import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import DynamicThemeProvider from './components/layout/DynamicThemeProvider';
import './index.css';

const container = document.getElementById('root');
if (!container) {
  throw new Error('渲染进程根节点 #root 不存在');
}

ReactDOM.createRoot(container).render(
  <React.StrictMode>
    <DynamicThemeProvider>
      <App />
    </DynamicThemeProvider>
  </React.StrictMode>,
);
