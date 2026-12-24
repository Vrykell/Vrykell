// Keeps the packaged context-menu COM surrogate warm so Explorer does not cold-start it on
// every right-click after the surrogate idle timeout. The helper is launched per user session
// only while the context menu is enabled; disabling the menu stops it.
#include <windows.h>
#include <objbase.h>
#include <shellapi.h>

namespace {

constexpr wchar_t keepAliveSwitch[] = L"--keepalive";
const GUID commandId = {0x8d41ba19, 0x3b2f, 0x4d6d, {0xa9, 0x6b, 0xfe, 0x3a, 0xd0, 0xec, 0x58, 0x21}};

bool keepAliveRequested() {
    int count = 0;
    LPWSTR* argv = CommandLineToArgvW(GetCommandLineW(), &count);
    if (!argv) return false;
    bool requested = false;
    for (int index = 1; index < count; ++index) {
        if (lstrcmpiW(argv[index], keepAliveSwitch) == 0) {
            requested = true;
            break;
        }
    }
    LocalFree(argv);
    return requested;
}

int runKeepAlive() {
    HANDLE mutex = CreateMutexW(nullptr, FALSE, L"Local\\Vrykell.ContextMenu.KeepAlive");
    if (!mutex) return 1;
    if (GetLastError() == ERROR_ALREADY_EXISTS) {
        CloseHandle(mutex);
        return 0;
    }
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) {
        CloseHandle(mutex);
        return 1;
    }
    IUnknown* held = nullptr;
    int failures = 0;
    for (;;) {
        if (!held) {
            if (FAILED(CoCreateInstance(commandId, nullptr, CLSCTX_LOCAL_SERVER, IID_IUnknown, reinterpret_cast<void**>(&held)))) {
                held = nullptr;
                if (++failures > 120) break;
                Sleep(1000);
                continue;
            }
            failures = 0;
        }
        Sleep(15000);
        IUnknown* probe = nullptr;
        if (FAILED(held->QueryInterface(IID_IUnknown, reinterpret_cast<void**>(&probe)))) {
            held->Release();
            held = nullptr;
        } else {
            probe->Release();
        }
    }
    if (held) held->Release();
    CoUninitialize();
    CloseHandle(mutex);
    return 0;
}

}  // namespace

int WINAPI wWinMain(HINSTANCE, HINSTANCE, PWSTR, int) {
    return keepAliveRequested() ? runKeepAlive() : 0;
}
