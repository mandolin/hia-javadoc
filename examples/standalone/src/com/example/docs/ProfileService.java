package com.example.docs;

/**
 * Renders standalone JavaDoc example data.
 *
 * @since 0.1.0
 */
public class ProfileService {
  /** Creates a profile service. */
  public ProfileService() {
  }

  /**
   * Returns a formatted display name.
   *
   * @param profile profile data
   * @return formatted display name
   */
  public String displayName(UserProfile profile) {
    return profile.name();
  }
}
