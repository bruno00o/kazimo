Pod::Spec.new do |s|
  s.name           = 'KazimoPasteboard'
  s.version        = '0.1.0'
  s.summary        = 'Local-only, expiring pasteboard access for secrets'
  s.author         = 'Kazimo'
  s.homepage       = 'https://github.com/bruno00o/kazimo'
  s.license        = 'MIT'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '**/*.swift'
end
