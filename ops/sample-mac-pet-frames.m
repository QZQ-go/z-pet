// Compare the cadence of visible pet changes, separately from cost measurements.
// clang -O2 -fobjc-arc -framework AppKit -framework Foundation -framework CoreGraphics -framework CoreMedia -framework CoreVideo -framework ScreenCaptureKit ops/sample-mac-pet-frames.m -o frames
// frames PID WINDOW_ID SECONDS X Y WIDTH HEIGHT  (window-local, top-left points)
// WINDOW_ID=0 selects the only eligible visible window. Never captures the desktop.
// ScreenCaptureKit can coalesce updates. This measures changes in the delivered
// sparse-grid changes at WindowServer timestamps, not callbacks or panel scanouts.
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <AppKit/AppKit.h>
#import <libproc.h>
#import <mach/mach_time.h>

static void fail(const char *message) {
    fprintf(stderr, "%s\n", message);
    exit(1);
}

static NSDictionary *intervals(NSArray<NSNumber *> *times) {
    if (times.count < 2) return @{@"count": @0};
    NSMutableArray<NSNumber *> *gaps = [NSMutableArray array];
    NSUInteger over50 = 0;
    for (NSUInteger i = 1; i < times.count; ++i) {
        double gap = times[i].doubleValue - times[i-1].doubleValue;
        [gaps addObject:@(gap)];
        if (gap > 50.5) ++over50; // tolerate timestamp jitter around 50 ms
    }
    [gaps sortUsingSelector:@selector(compare:)];
    return @{@"count": @(gaps.count), @"p50": gaps[(gaps.count - 1) / 2],
             @"p95": gaps[(gaps.count * 95 - 1) / 100], @"max": gaps.lastObject,
             @"over50p5": @(over50)};
}

@interface Frames : NSObject <SCStreamOutput, SCStreamDelegate>
@property NSMutableArray<NSNumber *> *complete;
@property NSMutableArray<NSNumber *> *changes;
@property NSUInteger sameGrid;
@property NSUInteger idle;
@property NSUInteger maxOpaque;
@property uint64_t lastHash;
@property double msPerTick;
@property CGFloat pointScale;
@property NSDictionary *firstAlpha;
@property NSDictionary *lastAlpha;
@end

@implementation Frames
- (void)stream:(SCStream *)stream didStopWithError:(NSError *)error {
    fail("Frame capture interrupted.");
}

- (void)stream:(SCStream *)stream didOutputSampleBuffer:(CMSampleBufferRef)sample ofType:(SCStreamOutputType)type {
    if (type != SCStreamOutputTypeScreen) return;
    NSArray *entries = (__bridge NSArray *)CMSampleBufferGetSampleAttachmentsArray(sample, false);
    NSDictionary *info = entries.firstObject;
    NSNumber *status = info[SCStreamFrameInfoStatus];
    if (!status) fail("Missing sample status.");
    if (status.intValue == SCFrameStatusIdle) { ++_idle; return; }
    if (status.intValue == SCFrameStatusStarted || status.intValue == SCFrameStatusStopped) return;
    if (status.intValue != SCFrameStatusComplete) fail("Blank or suspended display.");
    uint64_t ticks = [info[SCStreamFrameInfoDisplayTime] unsignedLongLongValue];
    double time = ticks * _msPerTick;
    if (!ticks || time <= _complete.lastObject.doubleValue) fail("Invalid display timestamps.");
    CVPixelBufferRef buffer = CMSampleBufferGetImageBuffer(sample);
    if (!buffer || CVPixelBufferGetPixelFormatType(buffer) != kCVPixelFormatType_32BGRA ||
        CVPixelBufferLockBaseAddress(buffer, kCVPixelBufferLock_ReadOnly) != kCVReturnSuccess)
        fail("Unavailable BGRA pixel buffer.");
    // Inspect a sparse pixel grid in place. Do not save any image data or hashes.
    const uint8_t *base = CVPixelBufferGetBaseAddress(buffer);
    size_t stride = CVPixelBufferGetBytesPerRow(buffer);
    size_t width = CVPixelBufferGetWidth(buffer), height = CVPixelBufferGetHeight(buffer);
    uint64_t hash = 14695981039346656037ULL;
    NSUInteger opaque = 0;
    NSUInteger sampleCount = 0;
    size_t minX = width, minY = height, maxX = 0, maxY = 0;
    double sumX = 0, sumY = 0;
    for (size_t y = 0; y < height; y += 4) {
        const uint8_t *line = (const uint8_t *)(base + y * stride);
        for (size_t x = 0; x < width; x += 4) {
            uint32_t pixel = ((const uint32_t *)line)[x];
            uint8_t alpha = line[x * 4 + 3];
            if (alpha > 16) {
                ++opaque;
                minX = MIN(minX, x); minY = MIN(minY, y);
                maxX = MAX(maxX, x); maxY = MAX(maxY, y);
                sumX += x; sumY += y; ++sampleCount;
            }
            hash = (hash ^ pixel) * 1099511628211ULL;
        }
    }
    CVPixelBufferUnlockBaseAddress(buffer, kCVPixelBufferLock_ReadOnly);
    _maxOpaque = MAX(_maxOpaque, opaque);
    if (sampleCount) {
        NSDictionary *alpha = @{
            @"x": @(minX / _pointScale), @"y": @(minY / _pointScale),
            @"width": @((maxX - minX) / _pointScale), @"height": @((maxY - minY) / _pointScale),
            @"centroidX": @((sumX / sampleCount) / _pointScale),
            @"centroidY": @((sumY / sampleCount) / _pointScale),
            @"samples": @(sampleCount),
        };
        if (!_firstAlpha) _firstAlpha = alpha;
        _lastAlpha = alpha;
    }
    if (_complete.count && hash == _lastHash) ++_sameGrid;
    else [_changes addObject:@(time)];
    _lastHash = hash;
    [_complete addObject:@(time)];
}
@end

static void waitFor(dispatch_semaphore_t signal) {
    if (dispatch_semaphore_wait(signal, dispatch_time(DISPATCH_TIME_NOW, 8 * NSEC_PER_SEC)))
        fail("ScreenCaptureKit timed out.");
}

static int run(int argc, const char **argv) {
    if (argc != 8) fail("Usage: frames PID WINDOW_ID SECONDS X Y WIDTH HEIGHT");
    long long n[7];
    for (int i = 0; i < 7; ++i) {
        char *end;
        n[i] = strtoll(argv[i+1], &end, 10);
        if (*end || end == argv[i+1] || n[i] < 0 || n[i] > UINT32_MAX) fail("Invalid integer.");
    }
    if (!n[0] || n[0] > INT_MAX || n[2] < 1 || n[2] > 120 || !n[5] || n[5] > 1024 || !n[6] || n[6] > 1024)
        fail("Expected PID, 1–120 seconds and a crop up to 1024 by 1024 points.");
    pid_t pid = (pid_t)n[0];
    char path[PROC_PIDPATHINFO_MAXSIZE];
    if (proc_pidpath(pid, path, sizeof(path)) <= 0) fail("Target is not running.");
    NSString *name = [NSString stringWithUTF8String:path].lastPathComponent;
    if (![name isEqualToString:@"z-pet"] && ![name isEqualToString:@"nsh-pet-spike"])
        fail("Expected z-pet or nsh-pet-spike.");
    // Initialize the WindowServer connection before ScreenCaptureKit starts.
    [NSApplication sharedApplication];
    if (!CGPreflightScreenCaptureAccess()) fail("No existing Screen Recording access. Skipping.");
    dispatch_semaphore_t signal = dispatch_semaphore_create(0);
    __block SCShareableContent *content;
    [SCShareableContent getShareableContentExcludingDesktopWindows:YES onScreenWindowsOnly:YES
        completionHandler:^(SCShareableContent *result, NSError *error) {
            content = result;
            dispatch_semaphore_signal(signal);
        }];
    waitFor(signal);
    if (!content) fail("Window discovery failed.");
    CGRect crop = CGRectMake(n[3], n[4], n[5], n[6]);
    SCWindow *target = nil;
    for (SCWindow *window in content.windows) {
        if (window.owningApplication.processID != pid || (n[1] && window.windowID != n[1])) continue;
        if (!CGRectContainsRect((CGRect){CGPointZero, window.frame.size}, crop)) continue;
        if (target) fail("Ambiguous window. Supply WINDOW_ID.");
        target = window;
    }
    if (!target) fail("Expected a visible pet window containing this crop.");
    SCContentFilter *filter = [[SCContentFilter alloc] initWithDesktopIndependentWindow:target];
    SCStreamConfiguration *config = [SCStreamConfiguration new];
    config.showsCursor = NO;
    config.capturesAudio = NO;
    config.ignoreShadowsSingleWindow = YES;
    config.minimumFrameInterval = kCMTimeZero;
    config.pixelFormat = kCVPixelFormatType_32BGRA;
    config.sourceRect = crop;
    config.width = lround(crop.size.width * filter.pointPixelScale);
    config.height = lround(crop.size.height * filter.pointPixelScale);
    config.queueDepth = 4;
    mach_timebase_info_data_t tb;
    mach_timebase_info(&tb);
    Frames *frames = [Frames new];
    frames.pointScale = filter.pointPixelScale > 0 ? filter.pointPixelScale : 1;
    frames.msPerTick = (double)tb.numer / tb.denom / 1e6;
    frames.complete = [NSMutableArray array];
    frames.changes = [NSMutableArray array];
    dispatch_queue_t queue = dispatch_queue_create("pet.frames", DISPATCH_QUEUE_SERIAL);
    SCStream *stream = [[SCStream alloc] initWithFilter:filter configuration:config delegate:frames];
    if (![stream addStreamOutput:frames type:SCStreamOutputTypeScreen sampleHandlerQueue:queue error:nil])
        fail("Cannot configure stream.");
    [stream startCaptureWithCompletionHandler:^(NSError *error) {
        if (error) fail("Cannot start capture.");
        dispatch_semaphore_signal(signal);
    }];
    waitFor(signal);
    [NSThread sleepForTimeInterval:n[2]];
    [stream stopCaptureWithCompletionHandler:^(NSError *error) {
        if (error) fail("Cannot stop capture.");
        dispatch_semaphore_signal(signal);
    }];
    waitFor(signal);
    dispatch_sync(queue, ^{});
    if (!frames.complete.count || !frames.maxOpaque) fail("No visible pixels found in frame sample.");
    double span = frames.complete.lastObject.doubleValue - frames.complete.firstObject.doubleValue;
    NSDictionary *result = @{
        @"windowId": @(target.windowID), @"seconds": @(n[2]), @"sampleSpanMs": @(span),
        @"cropPoints": @[@(n[3]), @(n[4]), @(n[5]), @(n[6])],
        @"pixels": @[@(config.width), @(config.height)], @"maxOpaqueGridPoints": @(frames.maxOpaque),
        @"completeFrames": @(frames.complete.count), @"idleFrames": @(frames.idle),
        @"sameSparseGridFrames": @(frames.sameGrid), @"sparseGridChangedFrames": @(frames.changes.count),
        @"sparseGridChangesPerSecond": @((frames.changes.count - 1) / (double)n[2]),
        @"firstSampledAlphaBoundsPoints": frames.firstAlpha ?: @{},
        @"lastSampledAlphaBoundsPoints": frames.lastAlpha ?: @{},
        @"frameIntervalMs": intervals(frames.complete), @"pixelChangeIntervalMs": intervals(frames.changes)
    };
    NSData *json = [NSJSONSerialization dataWithJSONObject:result options:0 error:NULL];
    if (!json) fail("Cannot format probe data.");
    fwrite(json.bytes, 1, json.length, stdout);
    putchar('\n');
    return 0;
}

int main(int argc, const char **argv) {
    @autoreleasepool { return run(argc, argv); }
}
