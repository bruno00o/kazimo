#include "xsmc.h"
#include "xsHost.h"
#include "mc.xs.h"
#include "driver/usb_serial_jtag.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"

#define kLineCapacity 512
#define kReceiveBuffer 1024
#define kTransmitBuffer 4096

static char gLine[kLineCapacity];
static size_t gLength = 0;
static bool gOverflow = false;

void xs_usbcdc_begin(xsMachine *the)
{
	usb_serial_jtag_driver_config_t config = { .rx_buffer_size = kReceiveBuffer, .tx_buffer_size = kTransmitBuffer };
	if (!usb_serial_jtag_is_driver_installed())
		usb_serial_jtag_driver_install(&config);
}

void xs_usbcdc_readLine(xsMachine *the)
{
	uint8_t byte;
	while (usb_serial_jtag_read_bytes(&byte, 1, 0) > 0) {
		if ('\r' == byte)
			continue;
		if ('\n' == byte) {
			gLine[gLength] = 0;
			bool valid = !gOverflow;
			gLength = 0;
			gOverflow = false;
			if (valid) {
				xsmcSetString(xsResult, gLine);
				return;
			}
			continue;
		}
		if (gLength + 1 >= kLineCapacity) {
			gOverflow = true;
			continue;
		}
		gLine[gLength++] = byte;
	}
}

void xs_usbcdc_write(xsMachine *the)
{
	const char *text = xsmcToString(xsArg(0));
	usb_serial_jtag_write_bytes(text, strlen(text), 0);
}

void xs_usbcdc_uptime(xsMachine *the)
{
	xsmcSetNumber(xsResult, esp_timer_get_time() / 1000.0);
}

void xs_usbcdc_micros(xsMachine *the)
{
	xsmcSetNumber(xsResult, (double)esp_timer_get_time());
}

void xs_usbcdc_memory(xsMachine *the)
{
	xsmcVars(2);
	xsmcSetNewArray(xsResult, 3);
	size_t values[3] = {
		heap_caps_get_free_size(MALLOC_CAP_8BIT),
		heap_caps_get_minimum_free_size(MALLOC_CAP_8BIT),
		heap_caps_get_largest_free_block(MALLOC_CAP_8BIT)
	};
	for (int i = 0; i < 3; i++) {
		xsmcSetInteger(xsVar(0), values[i]);
		xsmcSetInteger(xsVar(1), i);
		xsmcSetAt(xsResult, xsVar(1), xsVar(0));
	}
}
