package com.chipspencercreations.arctron

import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    hideSystemBars()
  }

  // Re-hide on every focus regain — Android brings the status/nav bars back
  // after a swipe-reveal or a return from the background, so a one-shot
  // hide in onCreate alone doesn't stay immersive across the app's lifetime.
  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) hideSystemBars()
  }

  private fun hideSystemBars() {
    WindowCompat.setDecorFitsSystemWindows(window, false)
    val controller = WindowInsetsControllerCompat(window, window.decorView)
    controller.hide(WindowInsetsCompat.Type.systemBars())
    // BEHAVIOR_SHOW_TRANSIENT_BY_SWIPE lets a swipe from the edge reveal the
    // bars temporarily (as an escape hatch) without permanently un-hiding
    // them — they auto-hide again once the user interacts elsewhere.
    controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
  }
}
