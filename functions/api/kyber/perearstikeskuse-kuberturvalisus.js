import { submit } from '../subscribe.js';

export { onRequest, onRequestOptions } from '../subscribe.js';
export const onRequestPost = context => submit(context, 'perearstikeskuse-kuberturvalisus');
