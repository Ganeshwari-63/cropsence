import { useEffect, useMemo, useState } from 'react'
import { useLanguage } from './locales/LanguageContext.jsx'
import { featureText, inappropriatePlantPhotoText, photoPreviewText } from './locales/featureText.js'

function makeSmallJpeg(file) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    const imageUrl = URL.createObjectURL(file)

    image.onload = () => {
      const maxSide = 1024
      const scale = Math.min(1, maxSide / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')

      canvas.width = Math.round(image.width * scale)
      canvas.height = Math.round(image.height * scale)

      const context = canvas.getContext('2d')

      if (!context) {
        URL.revokeObjectURL(imageUrl)
        reject(new Error('photo_prepare'))
        return
      }

      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(imageUrl)

      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('photo_resize'))
            return
          }

          const reader = new FileReader()

          reader.onloadend = () => {
            const dataUrl = reader.result

            if (typeof dataUrl !== 'string') {
              reject(new Error('photo_read'))
              return
            }

            resolve(dataUrl.split(',')[1])
          }

          reader.onerror = () => {
            reject(new Error('photo_read'))
          }

          reader.readAsDataURL(blob)
        },
        'image/jpeg',
        0.82
      )
    }

    image.onerror = () => {
      URL.revokeObjectURL(imageUrl)
      reject(new Error('photo_open'))
    }

    image.src = imageUrl
  })
}

export default function DiseasePage() {
  const { language } = useLanguage()
  const t = featureText[language] || featureText.en
  const [file, setFile] = useState(null)
  const previewUrl = useMemo(() => file ? URL.createObjectURL(file) : '', [file])
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const expertReferral = result && (
    result.status === 'unclear' ||
    result.severity === 'severe' ||
    result.severity === 'unknown' ||
    result.confidence < 0.8 ||
    result.crop_confidence < 0.8 ||
    !result.crop || result.crop.toLowerCase() === 'unknown crop'
  )

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  function choosePhoto(event) {
    const chosenFile = event.target.files?.[0]

    if (!chosenFile) return

    if (!chosenFile.type.startsWith('image/')) {
      setError(t.photoType)
      setFile(null)
      return
    }

    if (chosenFile.size > 15 * 1024 * 1024) {
      setError(t.photoSize)
      setFile(null)
      return
    }

    setError('')
    setResult(null)
    setFile(chosenFile)
  }

  async function analyzePhoto() {
    if (!file) {
      setError(t.photoFirst)
      return
    }

    setLoading(true)
    setError('')
    setResult(null)

    try {
      const image = await makeSmallJpeg(file)

      const response = await fetch('/api/analyze-leaf', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          image,
          mimeType: 'image/jpeg',
          language,
        }),
      })

      const responseBody = await response.text()
      let responseData = null
      try {
        responseData = responseBody ? JSON.parse(responseBody) : null
      } catch {
        // Keep the HTTP status below so a proxy or server HTML error is actionable.
      }

      if (!response.ok) {
        if (response.status === 422 && responseData?.code === 'INAPPROPRIATE_PHOTO') {
          setFile(null)
          setError(inappropriatePlantPhotoText[language] || inappropriatePlantPhotoText.en)
          return
        }
        setError(responseData?.error || `The analysis server returned HTTP ${response.status} without a readable error. Check the server terminal output.`)
        return
      }

      if (!responseData) {
        setError('The analysis server returned an unreadable response. Check the server terminal output.')
        return
      }

      setResult(responseData)
    } catch (analysisError) {
      const message = analysisError instanceof Error ? analysisError.message : ''
      setError(message === 'Failed to fetch'
        ? 'Cannot reach the leaf-check server. Start the server and try again.'
        : message || t.photoError)
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="disease-page">
      <section className="disease-heading">
        <p className="section-label">{t.diseaseTitle}</p>
        <h1>{t.diseaseTitle}</h1>
        <p>Take or choose a clear photo of the affected plant. Include the whole plant in the frame for an overall damage estimate.</p>
      </section>

      <section className="photo-card">
        <div className="photo-buttons">
          <label className="secondary-button" htmlFor="leaf-camera">
            {t.takePhoto}
          </label>

          <input
            className="hidden-file-input"
            id="leaf-camera"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={choosePhoto}
          />

          <label className="secondary-button" htmlFor="leaf-upload">
            {t.choosePhoto}
          </label>

          <input
            className="hidden-file-input"
            id="leaf-upload"
            type="file"
            accept="image/*"
            onChange={choosePhoto}
          />
        </div>

        {previewUrl && (
          <img
            className="leaf-photo-preview"
            src={previewUrl}
            alt={photoPreviewText[language] || photoPreviewText.en}
          />
        )}

        {file && <p className="selected-file-name">{file.name}</p>}

        <button
          className="primary-button"
          type="button"
          onClick={analyzePhoto}
          disabled={!file || loading}
        >
          {loading ? t.analyzing : language === 'en' ? 'Analyze photo' : t.analyze}
        </button>

        {error && (
          <p className="error-message" role="alert">
            {error}
          </p>
        )}

        {result && (
          <section
            className={`analysis-result ${result.status || 'unclear'}`}
            aria-live="polite"
          >
            <p className="section-label">Plant health report</p>
            <h2>{result.disease_name || t.noDisease}</h2>
            <p>
              {t.crop}: {result.crop || t.notIdentified} · {t.status}:{' '}
              {t[result.status || 'unclear'] || t.unclear}
            </p>
            <p><strong>Crop identification confidence:</strong> {Math.round((result.crop_confidence || 0) * 100)}%</p>
            <p><strong>Severity:</strong> {result.severity || 'unknown'}</p>
            <p>
              <strong>Estimated leaf damage:</strong>{' '}
              {result.damage_estimate_reliable
                ? `about ${Math.round(result.damage_percent || 0)}%`
                : 'could not be estimated reliably from this photo'}
            </p>
            <p>
              <strong>Estimated whole-plant damage:</strong>{' '}
              {result.whole_plant_damage_reliable
                ? `about ${Math.round(result.whole_plant_damage_percent || 0)}%`
                : 'not visible clearly enough in this photo'}
              {!result.whole_plant_damage_reliable && (
                <> Frame the entire plant in the photo for this estimate.</>
              )}
            </p>

            {typeof result.confidence === 'number' && (
              <p>
                <strong>Diagnosis confidence estimate:</strong> {Math.round(result.confidence * 100)}%
              </p>
            )}

            {result.symptoms_seen?.length > 0 && (
              <>
                <h3>{t.noticed}</h3>
                <ul>
                  {result.symptoms_seen.map((symptom) => (
                    <li key={symptom}>{symptom}</li>
                  ))}
                </ul>
              </>
            )}

            {result.likely_causes?.length > 0 && (
              <>
                <h3>Possible causes</h3>
                <ul>
                  {result.likely_causes.map((cause) => (
                    <li key={cause}>{cause}</li>
                  ))}
                </ul>
              </>
            )}

            {result.simple_advice?.length > 0 && (
              <>
                <h3>{t.nextSteps}</h3>
                <ul>
                  {result.simple_advice.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </>
            )}

            <h3>When to contact an expert</h3>
            <p>{result.when_to_call_expert || t.expert}</p>

            {expertReferral && (
              <aside className="disease-expert-referral" role="alert">
                <h3>{t.expertReview || 'Please contact an agriculture expert'}</h3>
                <p>{t.expertReviewNote || 'The crop or diagnosis is uncertain, confidence is below 80%, or the damage is severe. Ask your local agriculture officer or Krishi Vigyan Kendra to inspect the plant before treatment.'}</p>
              </aside>
            )}
          </section>
        )}

      </section>
    </main>
  )
}
