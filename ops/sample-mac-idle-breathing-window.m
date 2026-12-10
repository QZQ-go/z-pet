#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#include <stdio.h>
#include <stdlib.h>

int main(int argc, const char *argv[]) {
    if (argc != 2) return 1;

    @autoreleasepool {
        NSArray<NSDictionary *> *windows = CFBridgingRelease(CGWindowListCopyWindowInfo(
            kCGWindowListOptionAll | kCGWindowListExcludeDesktopElements,
            kCGNullWindowID));
        int pid = atoi(argv[1]);
        NSMutableArray *matches = [NSMutableArray array];
        for (NSDictionary *window in windows) {
            if ([window[(__bridge NSString *)kCGWindowOwnerPID] intValue] == pid) {
                [matches addObject:@{
                    @"bounds": window[(__bridge NSString *)kCGWindowBounds],
                    @"onscreen": window[(__bridge NSString *)kCGWindowIsOnscreen] ?: @NO
                }];
            }
        }

        CGEventRef event = CGEventCreate(NULL);
        if (!event) return 1;
        CGPoint cursor = CGEventGetLocation(event);
        CFRelease(event);

        NSData *json = [NSJSONSerialization dataWithJSONObject:@{
            @"windows": matches,
            @"cursor": @[@(cursor.x), @(cursor.y)],
            @"displayAsleep": @(CGDisplayIsAsleep(CGMainDisplayID()))
        } options:0 error:NULL];
        if (!json) return 1;
        fwrite(json.bytes, 1, json.length, stdout);
    }
}
