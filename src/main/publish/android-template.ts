// A small native Kotlin app: one screen, Android's own views, data kept on the phone and no third-party library.
// It is the baseline the coding agent extends from the brief, and it builds as it is.
const xml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '\\"').replaceAll("'", "\\'")

export const gradleVersion = '9.9.4'
export const gradleChecksum = 'b2e9488498a2495d12f499d55c9a16fc48b1961ef051d384e13276e333de9f9b'

export function androidFiles(name: string, appId: string): Record<string, string> {
  const source = 'app/src/main/kotlin/' + appId.replaceAll('.', '/') + '/MainActivity.kt'
  return {
    'settings.gradle.kts': `pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "app"
include(":app")
`,
    'build.gradle.kts': `plugins {
    // Kotlin support is built into the Android plugin from version 9.
    id("com.android.application") version "9.4.0" apply false
}
`,
    'gradle.properties': 'org.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8\nandroid.useAndroidX=true\n',
    '.gitignore': '.gradle/\nbuild/\nlocal.properties\n*.jks\n*.keystore\n',
    'app/build.gradle.kts': `plugins {
    id("com.android.application")
}

// Planaria passes the key and version for a release. No secret is ever stored in this file.
val keystore = System.getenv("PLANARIA_KEYSTORE")

android {
    namespace = "${appId}"
    compileSdk = 36

    defaultConfig {
        applicationId = "${appId}"
        minSdk = 26
        targetSdk = 36
        versionCode = System.getenv("PLANARIA_VERSION_CODE")?.toInt() ?: 1
        versionName = System.getenv("PLANARIA_VERSION_NAME") ?: "1.0"
    }

    signingConfigs {
        if (keystore != null) create("release") {
            storeFile = file(keystore)
            storePassword = System.getenv("PLANARIA_KEY_PASSWORD")
            keyAlias = "upload"
            keyPassword = System.getenv("PLANARIA_KEY_PASSWORD")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
`,
    'app/src/main/AndroidManifest.xml': `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/AppTheme">
        <activity android:name=".MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
    'app/src/main/res/values/strings.xml': `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${xml(name)}</string>
    <string name="add">Add</string>
    <string name="hint">What do you want to remember?</string>
    <string name="empty">Nothing here yet. Add your first entry above.</string>
</resources>
`,
    'app/src/main/res/values-zh/strings.xml': `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="add">添加</string>
    <string name="hint">想记下什么？</string>
    <string name="empty">还没有内容，先在上面添加一条。</string>
</resources>
`,
    'app/src/main/res/values/styles.xml': `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="brand">#16655A</color>
    <color name="paper">#F7F6EE</color>
    <style name="AppTheme" parent="@android:style/Theme.Material.Light.NoActionBar">
        <item name="android:colorAccent">@color/brand</item>
        <item name="android:windowBackground">@color/paper</item>
    </style>
</resources>
`,
    'app/src/main/res/drawable/ic_mark.xml': `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">
    <path android:fillColor="#F7F6EE" android:pathData="M34,54a20,20 0 1,1 20,20H34Z" />
</vector>
`,
    'app/src/main/res/mipmap-anydpi/ic_launcher.xml': `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/brand" />
    <foreground android:drawable="@drawable/ic_mark" />
</adaptive-icon>
`,
    [source]: `package ${appId}

import android.app.Activity
import android.graphics.Typeface
import android.os.Bundle
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

data class Entry(val text: String, var done: Boolean)

class MainActivity : Activity() {
    private val entries = mutableListOf<Entry>()
    private lateinit var list: LinearLayout
    private val store by lazy { getSharedPreferences("entries", MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        load()
        val gap = (20 * resources.displayMetrics.density).toInt()
        val input = EditText(this).apply { setHint(R.string.hint) }
        list = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(gap, gap, gap, gap)
            addView(TextView(context).apply {
                setText(R.string.app_name)
                textSize = 28f
                setTypeface(typeface, Typeface.BOLD)
            })
            addView(input, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
            addView(Button(context).apply {
                setText(R.string.add)
                setOnClickListener {
                    val text = input.text.toString().trim()
                    if (text.isNotEmpty()) {
                        entries.add(0, Entry(text, false))
                        input.text.clear()
                        save()
                        render()
                    }
                }
            })
            addView(list)
        }
        setContentView(ScrollView(this).apply {
            addView(page)
            // Keep content clear of the status and navigation bars.
            setOnApplyWindowInsetsListener { view, insets ->
                @Suppress("DEPRECATION")
                view.setPadding(0, insets.systemWindowInsetTop, 0, insets.systemWindowInsetBottom)
                insets
            }
        })
        render()
    }

    private fun render() {
        list.removeAllViews()
        if (entries.isEmpty()) list.addView(TextView(this).apply { setText(R.string.empty) })
        for (entry in entries) list.addView(CheckBox(this).apply {
            text = entry.text
            isChecked = entry.done
            textAlignment = View.TEXT_ALIGNMENT_VIEW_START
            setOnCheckedChangeListener { _, checked -> entry.done = checked; save() }
        })
    }

    private fun load() {
        val saved = runCatching { JSONArray(store.getString("list", "[]")) }.getOrDefault(JSONArray())
        for (i in 0 until saved.length()) saved.optJSONObject(i)?.let {
            entries.add(Entry(it.optString("text"), it.optBoolean("done")))
        }
    }

    private fun save() {
        val saved = JSONArray()
        for (entry in entries) saved.put(JSONObject().put("text", entry.text).put("done", entry.done))
        store.edit().putString("list", saved.toString()).apply()
    }
}
`
  }
}
