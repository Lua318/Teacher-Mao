import { modelOptions } from './config';

let started = false;
let warmWorker: Worker | undefined;

export function warmUpGestureBackend() {
    if (started || typeof Worker === 'undefined') return;
    started = true;
    try {
        const worker = new Worker(
            new URL(import.meta.env.BASE_URL + 'hand-worker.js?v=4', location.href),
        );
        worker.onmessage = ({ data }) => {
            if (data.type === 'ready') {
                warmWorker = worker;
            } else if (data.type === 'error') {
                if (warmWorker === worker) warmWorker = undefined;
                worker.terminate();
            }
        };
        worker.onerror = () => {
            if (warmWorker === worker) warmWorker = undefined;
            worker.terminate();
        };
        worker.postMessage({ type: 'start', options: modelOptions, delegate: 'CPU' });
    } catch {
        /* 真正的启动流程已有主线程回退兜底。 */
    }
}

export function takeWarmWorker(): Worker | null {
    if (!warmWorker) return null;
    const worker = warmWorker;
    warmWorker = undefined;
    return worker;
}