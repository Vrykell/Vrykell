#include <windows.h>
#include <shobjidl.h>
#include <shellapi.h>
#include <wrl/client.h>
#include <cstdio>
#include "arguments.h"

using Microsoft::WRL::ComPtr;
static const GUID commandId = {0x8d41ba19, 0x3b2f, 0x4d6d, {0xa9, 0x6b, 0xfe, 0x3a, 0xd0, 0xec, 0x58, 0x21}};
#define CHECK(value) do { if (!(value)) { std::fprintf(stderr, "Failed at line %d\n", __LINE__); return 1; } } while (false)

int wmain(int argc, wchar_t** argv) {
    CHECK(argc == 2);
    CHECK(SUCCEEDED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED)));
    for (const auto& path : { L"C:\\", L"C:\\Work space\\\x9879\x76ee & notes", L"\\\\server\\share\\", L"C:\\it's\\folder" }) {
        const std::wstring line = L"app " + quoteProcessArgument(path);
        int count = 0;
        PWSTR* parsed = CommandLineToArgvW(line.c_str(), &count);
        CHECK(parsed && count == 2 && wcscmp(parsed[1], path) == 0);
        LocalFree(parsed);
    }
    if (wcscmp(argv[1], L"--registered") == 0) {
        ComPtr<IExplorerCommand> command;
        HRESULT hr = CoCreateInstance(commandId, nullptr, CLSCTX_LOCAL_SERVER, IID_PPV_ARGS(&command));
        if (FAILED(hr)) std::fprintf(stderr, "COM activation HRESULT: %08lx\n", static_cast<unsigned long>(hr));
        CHECK(SUCCEEDED(hr));
        PWSTR title = nullptr;
        CHECK(SUCCEEDED(command->GetTitle(nullptr, &title)) && title && *title);
        CoTaskMemFree(title);
        std::puts("Registered COM activation passed.");
        return 0;
    }
    HMODULE dll = LoadLibraryW(argv[1]); CHECK(dll);
    auto getClass = reinterpret_cast<HRESULT(__stdcall*)(REFCLSID, REFIID, void**)>(GetProcAddress(dll, "DllGetClassObject"));
    auto canUnload = reinterpret_cast<HRESULT(__stdcall*)()>(GetProcAddress(dll, "DllCanUnloadNow"));
    CHECK(getClass && canUnload && canUnload() == S_OK);
    {
        ComPtr<IClassFactory> factory;
        CHECK(SUCCEEDED(getClass(commandId, IID_PPV_ARGS(&factory))));
        ComPtr<IExplorerCommand> command;
        CHECK(SUCCEEDED(factory->CreateInstance(nullptr, IID_PPV_ARGS(&command))));
        CHECK(canUnload() == S_FALSE);
        CHECK(command->GetTitle(nullptr, nullptr) == E_POINTER);
        PWSTR title = nullptr; CHECK(SUCCEEDED(command->GetTitle(nullptr, &title)) && title && *title); CoTaskMemFree(title);
        PWSTR icon = nullptr; CHECK(SUCCEEDED(command->GetIcon(nullptr, &icon)) && icon && wcsstr(icon, L",-101")); CoTaskMemFree(icon);
        for (const int size : { 16, 32 }) {
            HICON image = static_cast<HICON>(LoadImageW(dll, MAKEINTRESOURCEW(101), IMAGE_ICON, size, size, LR_DEFAULTCOLOR));
            CHECK(image);
            DestroyIcon(image);
        }
        EXPCMDSTATE state; CHECK(SUCCEEDED(command->GetState(nullptr, FALSE, &state)) && state == ECS_ENABLED);
        ComPtr<IObjectWithSite> site; CHECK(SUCCEEDED(command.As(&site)));
        CHECK(SUCCEEDED(site->SetSite(nullptr)));
        CHECK(FAILED(command->Invoke(nullptr, nullptr)));
        wchar_t path[MAX_PATH]{}; CHECK(GetTempPathW(MAX_PATH, path));
        ComPtr<IShellItem> item; CHECK(SUCCEEDED(SHCreateItemFromParsingName(path, nullptr, IID_PPV_ARGS(&item))));
        ComPtr<IShellItemArray> items; CHECK(SUCCEEDED(SHCreateShellItemArrayFromShellItem(item.Get(), IID_PPV_ARGS(&items))));
        CHECK(SUCCEEDED(command->GetState(items.Get(), FALSE, &state)) && state == ECS_ENABLED);
        PIDLIST_ABSOLUTE firstId = nullptr;
        PIDLIST_ABSOLUTE secondId = nullptr;
        CHECK(SUCCEEDED(SHGetIDListFromObject(item.Get(), &firstId)));
        wchar_t windows[MAX_PATH]{};
        CHECK(GetWindowsDirectoryW(windows, MAX_PATH) > 0);
        ComPtr<IShellItem> second;
        CHECK(SUCCEEDED(SHCreateItemFromParsingName(windows, nullptr, IID_PPV_ARGS(&second))));
        CHECK(SUCCEEDED(SHGetIDListFromObject(second.Get(), &secondId)));
        LPCITEMIDLIST selected[2] = {firstId, secondId};
        ComPtr<IShellItemArray> multiple;
        CHECK(SUCCEEDED(SHCreateShellItemArrayFromIDLists(2, selected, &multiple)));
        CHECK(SUCCEEDED(command->GetState(multiple.Get(), FALSE, &state)) && state == ECS_HIDDEN);
        CoTaskMemFree(firstId);
        CoTaskMemFree(secondId);
        ComPtr<IShellItem> virtualFolder;
        if (SUCCEEDED(SHCreateItemFromParsingName(L"::{20D04FE0-3AEA-1069-A2D8-08002B30309D}", nullptr, IID_PPV_ARGS(&virtualFolder)))) {
            ComPtr<IShellItemArray> virtualItems;
            if (SUCCEEDED(SHCreateShellItemArrayFromShellItem(virtualFolder.Get(), IID_PPV_ARGS(&virtualItems))))
                CHECK(SUCCEEDED(command->GetState(virtualItems.Get(), FALSE, &state)) && state == ECS_HIDDEN);
        }
        GUID name{}; CHECK(SUCCEEDED(command->GetCanonicalName(&name)) && name == commandId);
    }
    {
        wchar_t temp[MAX_PATH]{};
        CHECK(GetTempPathW(MAX_PATH, temp));
        const std::wstring root = std::wstring(temp) + L"vrykell-menu-test-" + std::to_wstring(GetCurrentProcessId());
        const std::wstring menuFolder = root + L"\\windows-context-menu";
        const std::wstring copiedDll = menuFolder + L"\\VrykellExplorerCommand-test.dll";
        const std::wstring application = root + L"\\vrykell.exe";
        CHECK(CreateDirectoryW(root.c_str(), nullptr));
        CHECK(CreateDirectoryW(menuFolder.c_str(), nullptr));
        CHECK(CopyFileW(argv[1], copiedDll.c_str(), FALSE));
        HANDLE empty = CreateFileW(application.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
        CHECK(empty != INVALID_HANDLE_VALUE);
        CloseHandle(empty);
        HMODULE deployed = LoadLibraryW(copiedDll.c_str());
        CHECK(deployed);
        auto deployedClass = reinterpret_cast<HRESULT(__stdcall*)(REFCLSID, REFIID, void**)>(GetProcAddress(deployed, "DllGetClassObject"));
        CHECK(deployedClass);
        ComPtr<IClassFactory> deployedFactory;
        CHECK(SUCCEEDED(deployedClass(commandId, IID_PPV_ARGS(&deployedFactory))));
        ComPtr<IExplorerCommand> deployedCommand;
        CHECK(SUCCEEDED(deployedFactory->CreateInstance(nullptr, IID_PPV_ARGS(&deployedCommand))));
        PWSTR reusedIcon = nullptr;
        CHECK(SUCCEEDED(deployedCommand->GetIcon(nullptr, &reusedIcon)) && reusedIcon && wcscmp(reusedIcon, application.c_str()) == 0);
        CoTaskMemFree(reusedIcon);
        deployedCommand.Reset();
        deployedFactory.Reset();
        FreeLibrary(deployed);
        DeleteFileW(copiedDll.c_str());
        DeleteFileW(application.c_str());
        RemoveDirectoryW(menuFolder.c_str());
        RemoveDirectoryW(root.c_str());
    }
    CHECK(canUnload() == S_OK);
    FreeLibrary(dll); CoUninitialize();
    std::puts("Native context menu tests passed.");
    return 0;
}
