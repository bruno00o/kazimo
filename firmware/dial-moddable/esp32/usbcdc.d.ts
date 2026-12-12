declare module "usbcdc" {
  export function begin(): void;
  export function readLine(): string | undefined;
  export function write(text: string): void;
  export function uptime(): number;
  export function micros(): number;
  export function memory(): [number, number, number];
}
