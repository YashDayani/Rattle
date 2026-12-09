import '@src/index.css';
import { setupExtensionPage } from '@extension/shared';
import Options from '@src/Options';
import { createRoot } from 'react-dom/client';

// Tokens and theme before the first render, so nothing paints in the wrong colours.
setupExtensionPage();

const init = () => {
  const appContainer = document.querySelector('#app-container');
  if (!appContainer) {
    throw new Error('Can not find #app-container');
  }
  const root = createRoot(appContainer);
  root.render(<Options />);
};

init();
