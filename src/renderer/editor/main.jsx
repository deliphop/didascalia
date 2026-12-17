import { render } from 'preact';
import { App, loadInit } from './app.jsx';
import { setState } from './store.js';

render(<App />, document.getElementById('root'));

window.api.invoke('app:init').then(loadInit);
window.api.invoke('displays:list').then((displays) => setState({ displays }));
